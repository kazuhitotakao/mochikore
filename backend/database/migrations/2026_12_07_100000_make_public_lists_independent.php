<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        foreach (['public_list_groups', 'public_list_items'] as $table) {
            Schema::table($table, function (Blueprint $blueprint) {
                $blueprint->dropForeign(['packing_list_id']);
                $blueprint->renameColumn('packing_list_id', 'public_list_id');
            });
        }

        Schema::table('public_lists', function (Blueprint $table) {
            $table->dropForeign(['packing_list_id']);
            $table->dropIndex(['published_at', 'packing_list_id']);
            $table->renameColumn('packing_list_id', 'id');
        });

        // D-196：既存URLの番号は変えず、次の公開からは元のリストとは別に採番する。
        DB::statement('ALTER TABLE public_lists MODIFY id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT');

        Schema::table('public_lists', function (Blueprint $table) {
            $table->foreignId('packing_list_id')->nullable()->unique()->constrained()->nullOnDelete();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->index(['published_at', 'id']);
            $table->index(['user_id', 'published_at', 'id']);
        });

        DB::statement('UPDATE public_lists JOIN packing_lists ON packing_lists.id = public_lists.id SET public_lists.packing_list_id = packing_lists.id, public_lists.user_id = packing_lists.user_id');

        foreach (['public_list_groups', 'public_list_items'] as $table) {
            Schema::table($table, function (Blueprint $blueprint) {
                $blueprint->foreign('public_list_id')->references('id')->on('public_lists')->cascadeOnDelete();
            });
        }

        Schema::table('packing_lists', function (Blueprint $table) {
            $table->foreignId('source_public_list_id')->nullable()->constrained('public_lists')->nullOnDelete();
        });

        DB::statement('UPDATE packing_lists AS copies JOIN public_lists ON public_lists.packing_list_id = copies.source_list_id SET copies.source_public_list_id = public_lists.id');

        Schema::table('list_reports', function (Blueprint $table) {
            $table->foreignId('public_list_id')->nullable()->constrained()->cascadeOnDelete();
            $table->unsignedBigInteger('packing_list_id')->nullable()->change();
        });

        // 公開中の通報は公開内容に付け直す。過去の運営対応用の記録は元の参照で引き続き保持する。
        DB::statement('UPDATE list_reports JOIN public_lists ON public_lists.packing_list_id = list_reports.packing_list_id SET list_reports.public_list_id = public_lists.id, list_reports.packing_list_id = NULL');
    }

    public function down(): void
    {
        if (DB::table('public_lists')->whereNull('packing_list_id')->exists()) {
            throw new LogicException('元のリストを削除した公開内容を、以前の構成では保持できません。');
        }

        DB::statement('UPDATE packing_lists AS copies JOIN public_lists ON public_lists.id = copies.source_public_list_id SET copies.source_list_id = public_lists.packing_list_id WHERE copies.source_list_id IS NULL');
        DB::statement('UPDATE list_reports JOIN public_lists ON public_lists.id = list_reports.public_list_id SET list_reports.packing_list_id = public_lists.packing_list_id');

        Schema::table('list_reports', function (Blueprint $table) {
            $table->dropConstrainedForeignId('public_list_id');
            $table->unsignedBigInteger('packing_list_id')->nullable(false)->change();
        });
        Schema::table('packing_lists', function (Blueprint $table) {
            $table->dropConstrainedForeignId('source_public_list_id');
        });

        foreach (['public_list_groups', 'public_list_items'] as $table) {
            Schema::table($table, function (Blueprint $blueprint) {
                $blueprint->dropForeign(['public_list_id']);
            });
            DB::statement("UPDATE {$table} JOIN public_lists ON public_lists.id = {$table}.public_list_id SET {$table}.public_list_id = public_lists.packing_list_id");
            Schema::table($table, function (Blueprint $blueprint) {
                $blueprint->renameColumn('public_list_id', 'packing_list_id');
            });
        }

        Schema::table('public_lists', function (Blueprint $table) {
            $table->dropForeign(['user_id']);
            $table->dropIndex(['user_id', 'published_at', 'id']);
            $table->dropIndex(['published_at', 'id']);
            $table->dropColumn('user_id');
            $table->dropForeign(['packing_list_id']);
            $table->dropUnique(['packing_list_id']);
        });
        DB::statement('ALTER TABLE public_lists DROP PRIMARY KEY, DROP COLUMN id, MODIFY packing_list_id BIGINT UNSIGNED NOT NULL, ADD PRIMARY KEY (packing_list_id)');
        Schema::table('public_lists', function (Blueprint $table) {
            $table->foreign('packing_list_id')->references('id')->on('packing_lists')->cascadeOnDelete();
            $table->index(['published_at', 'packing_list_id']);
        });

        // 上の移行で名前を変えた既存の索引は参照列に追随する。
        foreach (['public_list_groups', 'public_list_items'] as $table) {
            Schema::table($table, function (Blueprint $blueprint) {
                $blueprint->foreign('packing_list_id')->references('packing_list_id')->on('public_lists')->cascadeOnDelete();
            });
        }
    }
};
