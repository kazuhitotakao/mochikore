<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * D-250：項目・グループの非表示。共同編集のメンバーにも同じに隠す（チェックと同じくリストの中身の状態）ので、
 * 本人ごとの表ではなく、項目・グループの行に持つ。公開の写しは見えている分だけを写すので、写しには持たない。
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('packing_list_items', function (Blueprint $table) {
            $table->boolean('is_hidden')->default(false);
        });

        Schema::table('packing_list_groups', function (Blueprint $table) {
            $table->boolean('is_hidden')->default(false);
        });
    }

    public function down(): void
    {
        Schema::table('packing_list_groups', function (Blueprint $table) {
            $table->dropColumn('is_hidden');
        });

        Schema::table('packing_list_items', function (Blueprint $table) {
            $table->dropColumn('is_hidden');
        });
    }
};
