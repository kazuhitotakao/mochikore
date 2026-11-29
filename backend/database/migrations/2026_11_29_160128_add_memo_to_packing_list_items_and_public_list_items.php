<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        // D-141・V-33：持ち物の補足のメモ。任意で200文字まで、途中の改行を残す。今ある持ち物はメモなし（null）
        Schema::table('packing_list_items', function (Blueprint $table) {
            $table->string('memo', 200)->nullable()->after('name');
        });

        // D-136：公開の写しにもメモを写す。公開した後に元のメモを変えても、写しは変えない
        Schema::table('public_list_items', function (Blueprint $table) {
            $table->string('memo', 200)->nullable()->after('name');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('public_list_items', function (Blueprint $table) {
            $table->dropColumn('memo');
        });

        Schema::table('packing_list_items', function (Blueprint $table) {
            $table->dropColumn('memo');
        });
    }
};
