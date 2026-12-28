<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * D-295：未分類の項目を、グループの間・いちばん上にも置けるようにする。どのグループのすぐ上にあるか（NULL は全部のグループの下）。
     * 今ある項目は NULL（今までどおりいちばん下）のまま。グループの中の項目では使わない（いつも NULL）。
     * グループが消えたときは、消す前に次のグループへ付け替える（UngroupedPlacementService）。漏れても項目は残し、いちばん下に出す。
     */
    public function up(): void
    {
        Schema::table('packing_list_items', function (Blueprint $table) {
            $table->foreignId('above_group_id')->nullable()->after('group_id')->constrained('packing_list_groups')->nullOnDelete();
        });
        Schema::table('public_list_items', function (Blueprint $table) {
            $table->foreignId('above_group_id')->nullable()->after('group_id')->constrained('public_list_groups')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('packing_list_items', function (Blueprint $table) {
            $table->dropConstrainedForeignId('above_group_id');
        });
        Schema::table('public_list_items', function (Blueprint $table) {
            $table->dropConstrainedForeignId('above_group_id');
        });
    }
};
